// A chat in a process of its own, as the server talks to it (§app/chat-processes): the same ChatHandle
// surface as a chat in this process, over the chat's socket (server/chat-runtime/link.ts). A command is
// a `call` frame answered by its `reply` (a refusal thrown again as the error class it names); the
// mirror is the last `state` the chat sent, which it sends before a reply whenever the call changed
// it; its lifecycle events reach this server's listeners through the one bus (emitChatEvent);
// browser frames pass through unparsed. Its server-hosted tools run here and its asks are answered
// from this server's own sources.
import { randomUUID } from "node:crypto";
import { type ChatCall, type ChatId, type ChatMethod, type ChatMethods, type ChatReply, maybeSentRefusal, noAnswer, type ServerToolCall, unreachedRefusal, unsentRefusal } from "../shared/chat-runtime";
import { ANSWER_MAX_CHARS } from "../shared/held-sends";
import type { ChatAskMethod, ChatRuntimeMirror, ChatWireFrame, ExitCause, FrameOf } from "../shared/chat-runtime-wire";
import type { EntryId, HEntry, ToolResult } from "../shared/harness";
import { CHAT_CLOSED_CLOSE_CODE, type ChatClientMessage, type ChatServerMessage } from "../shared/protocol";
import { isProfileFrame, withDefaultNote } from "./default-start-notes";
import { putBackDraft } from "./drafts";
import { idOf } from "./sessions-index";
import {
  answerChatAsk,
  type ChatClient,
  ChatHandle,
  deliverServerToolCall,
  emitChatEvent,
  errorOfRefusal,
  fileSnapshot,
  specialHostOf,
} from "./chat-handle";
import { awaitFrame, type Link, type LinkEnd } from "./chat-runtime/link";
import { editsAsked } from "./edit-ask-port";
import { sessionRowChanged, sessionsChanged } from "./list-generation";
import { frameMember } from "./member-frame";

/** The text a call gets when the chat's process can't be reached (design §2.5). */
export const UNREACHABLE = "The chat's process is not reachable right now.";
/** What a served call hears when it names another chat or session than its link's. */
const NOT_THIS_CHAT = "Refused: this call names another chat than the one it came from.";
/** How long a command waits for a chat whose link is down to be linked again (a reconnect, a reload). */
export const RELINK_WAIT_MS = 15_000;
/** The wait in use (tests shorten it), as server/ws.ts openRetry. */
export const relinkWait = { ms: RELINK_WAIT_MS };
/** The run events a chat keeps until acknowledged (its outbox); the others are ticks. */
const FACTS = new Set(["run.start", "user.entered", "user.end", "run.settled"]);
/** How often the ticks handled are acknowledged, at most. */
const RUN_ACK_MS = 200;
/** At most this many panes' sends kept unanswered (OwedSend); past it the oldest comes back to its pane, never dropped. */
export const OWED_SENDS_MAX = 200;

/** A pane's prompt or steer, kept from the moment the handle takes it until the chat answers it (an
    acknowledgement or a refusal naming it), so a link that drops can't lose it in silence
    (§chat.transcript/instant-open): sent again once the link is back (the chat takes an id once, so one it
    already took is only acknowledged again), handed back when it isn't back in time. */
interface OwedSend {
  /** The pane's client id on the link. */
  paneId: string;
  frame: FrameOf<"client.msg">;
  /** Written to a link: the chat may have it. Unwritten ones came while the link was down. */
  written: boolean;
}

/** The send a chat's frame to a pane answers, from the frame as the chat wrote it: an acknowledgement or a refusal
    naming one (`id`), a departure from its queue, or the chat's goodbye (`all`: it is going, and the pane hands back
    every send it never had acknowledged). Read only from small frames that start like one of these, so a reply's
    stream is never parsed. Any chat's code writes these the same way, an older one included. */
export function answerOf(json: string): { id: string } | { all: true } | null {
  if (json.length > ANSWER_MAX_CHARS) return null;
  if (!json.startsWith('{"type":"send_ack"') && !json.startsWith('{"type":"error"') && !json.startsWith('{"type":"queue_item_gone"')) return null;
  let f: { type?: unknown; clientId?: unknown; itemId?: unknown; code?: unknown };
  try {
    f = JSON.parse(json) as typeof f;
  } catch {
    return null;
  }
  if (f.type === "queue_item_gone") return typeof f.itemId === "string" ? { id: f.itemId } : null;
  if (typeof f.clientId === "string" && f.clientId) return { id: f.clientId };
  return f.type === "error" && f.code === "reloaded" ? { all: true } : null;
}

/** The commands that start work in a chat's folder. */
const STARTS_WORK: ReadonlySet<ChatMethod> = new Set<ChatMethod>(["send", "deliverToAgent", "deliverTopicBatch", "resumeWorker"]);

/** What the server does with what a chat process tells it, beyond the handle itself. */
export interface RemoteHooks {
  /** Before a message or a worker's start reaches the chat: its retired folder comes back, if it has one (server/worktree-retire-notes.ts),
      and a new chat's first message is checked against its folder's decisions (rebuilt first when they changed). Throws only to
      refuse the message (its sentence goes back to the pane, or to the caller): a first message whose rebuild failed. Reading a chat never gets here. */
  beforeMessage?(h: RemoteChatHandle): Promise<void>;
  /** Cheap and sync: whether beforeMessage has anything to do for this chat now. */
  needsBeforeMessage?(h: RemoteChatHandle): boolean;
  /** A `state` frame arrived (idle stop, the Claude cap, the resource monitor). */
  state?(h: RemoteChatHandle): void;
  /** The chat said it exits on purpose. */
  exit?(h: RemoteChatHandle, cause: ExitCause): void;
  /** Its link ended (lost, closed, refused) without that exit. */
  linkEnd?(h: RemoteChatHandle, end: LinkEnd): void;
  /** The chat asks to reload on current code (§app.chat-processes/code-pickup). */
  reload?(h: RemoteChatHandle, auto: boolean): void;
  /** Whether a session is in a live link now (the `sova:link-live` hook a chat here reads). */
  linkLive?(sessionId: string): boolean;
  /** A worker chat's feed frame (proto 3). */
  feed?(h: RemoteChatHandle, f: FrameOf<"feed">): void;
  /** A design session's page, as it is written (proto 4). */
  designLive?(h: RemoteChatHandle, f: FrameOf<"design.live">): void;
  /** A parent chat's worker host asks (proto 3): an op, a watch, an unwatch. */
  worker?(h: RemoteChatHandle, f: FrameOf<"wk"> | FrameOf<"wk.watch"> | FrameOf<"wk.unwatch">): void;
}

const REQUEST_FRAMES = ["tool.call", "tool.abort", "ask"] as const;
type RequestFrame = FrameOf<(typeof REQUEST_FRAMES)[number]>;

/** A chat's requests that arrive before its handle exists, kept for it. */
export interface HeldRequests {
  /** Stop holding; the requests held so far, in order. */
  release(): RequestFrame[];
}

/** Hold what the chat asks on `link` until a handle takes the link: on adoption the chat sends the
    calls it queued while no server was there as soon as it gets `control`, before its `state`. */
export function holdRequests(link: Link): HeldRequests {
  const held: RequestFrame[] = [];
  const offs = REQUEST_FRAMES.map((t) => link.on(t, (f) => void held.push(f as RequestFrame)));
  return {
    release() {
      for (const off of offs) off();
      return held.splice(0);
    },
  };
}

/** Answer one of a chat's asks on `link`, from this server's own sources. */
function answerAsk(link: Link, path: string, f: FrameOf<"ask">): void {
  answerChatAsk(path, f.method, f.args).then(
    (result) => link.send({ t: "answer", id: f.id, ok: true, result: result ?? null }),
    (err) => link.send({ t: "answer", id: f.id, ok: false, error: { message: err instanceof Error ? err.message : String(err) } }),
  );
}

/** The asks a chat makes while it opens that need no handle of it: its MCP list (its session_start asks it). */
const OPEN_ASKS: ReadonlySet<ChatAskMethod> = new Set<ChatAskMethod>(["mcp.list"]);

/** Answer those asks on `link` while the chat opens, before any handle binds it: its open waits on
    them. Returns the stop, called before the handle takes the link: any other ask heard meanwhile is
    handed back to the link, which holds it for the handle as it would have with no one listening. */
export function answerOpenAsks(link: Link, path: string): () => void {
  const others: FrameOf<"ask">[] = [];
  const off = link.on("ask", (f) => {
    if (OPEN_ASKS.has(f.method)) answerAsk(link, path, f);
    else others.push(f);
  });
  return () => {
    off();
    link.handBack(others.splice(0));
  };
}

/** Where a chat's process runs: its unit and pid (the supervisor's record). */
export interface RemoteWhere {
  unit: string;
  pid: number;
}

/** A mirror as a listing reads it: all of it but the LLM count (exported for tests). */
export function mirrorListedKey(m: ChatRuntimeMirror): string {
  const { llm: _llm, ...rest } = m;
  return JSON.stringify(rest);
}

export class RemoteChatHandle extends ChatHandle {
  /** mirrorListedKey of the last state frame that started a new listing. */
  private listedKey: string | null = null;
  readonly where = "process" as const;
  mirror: ChatRuntimeMirror;
  private link!: Link;
  private calls = 0;
  private readonly pending = new Map<string, { call: ChatCall; resend: boolean; resolve(v: unknown): void; reject(e: unknown): void }>();
  /** Waiting for the link to come back: resolved by repoint, rejected when the handle ends. */
  private relinked: { promise: Promise<void>; resolve(): void; reject(e: unknown): void } | null = null;
  /** Call-backs within a served call, answered by the chat (`tool.backResult`). */
  private readonly backs = new Map<string, { resolve(v: unknown): void; reject(e: unknown): void }>();
  private backN = 0;
  /** The last run event handled (the chat numbers them; one told again is not handled twice). */
  private runN = 0;
  private ackTimer: NodeJS.Timeout | null = null;
  private readonly clients = new Map<string, ChatClient>();
  private readonly ids = new Map<ChatClient, string>();
  private readonly running = new Map<string, AbortController>();
  private offs: (() => void)[] = [];
  private ended = false;
  /** Panes' messages waiting on a retired folder's return, in order. */
  private messageGate: Promise<unknown> = Promise.resolve();
  private gating = 0;
  /** Panes attached when the chat reopened: gone from its process, until they reconnect. */
  private readonly reopened = new Set<string>();
  /** The last lifecycle seq heard: the next link's `control.since`. */
  lastSeq: number | null = null;
  /** The chat process's own pid, as the hello of the link it was last reached on said (Link.peerPid); null when unknown. */
  private procPid: number | null = null;
  /** Panes' prompts and steers the chat hasn't answered yet, by the send's own client id, oldest first. */
  private readonly owed = new Map<string, OwedSend>();

  constructor(
    readonly chatId: ChatId,
    readonly path: string,
    public at: RemoteWhere,
    link: Link,
    mirror: ChatRuntimeMirror,
    private readonly epoch: number,
    private readonly hooks: RemoteHooks = {},
    held?: HeldRequests,
  ) {
    super();
    this.mirror = mirror;
    this.bind(link);
    for (const f of held?.release() ?? []) this.request(link, f);
  }

  get closed(): boolean {
    return this.ended || this.mirror.closed;
  }
  /** Its process said it exits for a reload: the replacement takes this handle over (repoint), so
      a command meanwhile waits for it, as across a reconnect, never failing as unreachable. */
  get reloading(): boolean {
    return this.reloadingNow;
  }
  private reloadingNow = false;
  get linkOpen(): boolean {
    return this.link.isOpen;
  }

  /** Talk to the chat over this link from now on (a reconnect, or a reload's replacement process). */
  repoint(link: Link, at: RemoteWhere = this.at, mirror?: ChatRuntimeMirror): void {
    this.at = at;
    this.ended = false;
    this.reloadingNow = false;
    // A replacement process numbers its run events afresh.
    if (mirror) this.runN = 0;
    // Another process (a reload's replacement, or another pid in the chat's own hello than the last link's): it never
    // saw the sends the old one may have taken, so none goes again; each comes back, saying it may have arrived.
    // Before the panes are let go below.
    const pid = link.peerPid ?? null;
    const replaced = !!mirror || (pid !== null && this.procPid !== null && pid !== this.procPid);
    if (replaced) this.handBackOwed();
    this.bind(link);
    // Commands that waited for the link go now; a keyed send or a turn's end whose answer was lost, once more.
    for (const [id, p] of this.pending) {
      if (!p.resend) continue;
      p.resend = false;
      if (!link.send({ t: "call", call: p.call })) {
        this.pending.delete(id);
        p.reject(noAnswer(UNREACHABLE));
      }
    }
    this.relinked?.resolve();
    this.relinked = null;
    const kind = this.mirror.special;
    if (kind) specialHostOf(kind)?.relinked?.(this.path);
    if (mirror) {
      // A reload's replacement: the old process told every pane to reconnect, and each comes back.
      this.mirror = mirror;
      this.clients.clear();
      this.ids.clear();
    } else {
      // The same process, linked again: the panes still here (or attached while it was down) attach anew.
      for (const [clientId, client] of this.clients) this.sendAttach(clientId, client);
      // Then what they sent that the chat never answered, in order, before anything a pane sends from now on.
      this.sendOwed();
    }
  }

  private bind(link: Link): void {
    for (const off of this.offs) off();
    this.link = link;
    if (link.peerPid) this.procPid = link.peerPid;
    const on = <T extends FrameOf<ChatWireFrame["t"]>["t"]>(t: T, fn: (f: FrameOf<T>) => void) => this.offs.push(link.on(t, fn));
    on("reply", (f) => this.replied(f.reply));
    on("state", (f) => {
      this.mirror = f.mirror;
      // A new listing only when something besides the LLM count moved: its token ring turns over
      // every 30 s on its own, and the count reaches the in-flight hub through hooks.state, never a
      // row (§app.decisions/push: an idle chat must not start a comparison).
      const listed = mirrorListedKey(f.mirror);
      if (listed !== this.listedKey) {
        this.listedKey = listed;
        // The mirror is this chat's (busy, dialogs, its held state): only its row reads it.
        sessionRowChanged(this.path);
      }
      this.hooks.state?.(this);
    });
    // The chat's process bumped its own list generation (a turn, a tool's end, a store it wrote): its row is built
    // again; a store file it wrote moves its stat, which a listing tells from this process's own writes
    // (sessions-index storesMoved), and a chat home's records move homesGeneration.
    on("touched", () => sessionRowChanged(this.path));
    on("event", (f) => {
      this.lastSeq = f.event.seq;
      emitChatEvent(this.chatId, f.event.type, f.event.batch);
    });
    on("client.send", (f) => {
      if (this.owed.size) this.heardAnswer(f.clientId, f.json);
      const c = this.clients.get(f.clientId);
      if (!c) return;
      // Closing quietly (an archive): the chat's own goodbye, "reconnect", never reaches a pane;
      // everything before it (an ack, a refusal) does, in order.
      if (this.quietClose && isReconnectGoodbye(f.json)) return;
      if (isProfileFrame(f.json)) this.lastProfile = f.json;
      const json = withDefaultNote(this.path, f.json);
      if (c.sendRaw) c.sendRaw(json);
      else c.send(JSON.parse(json));
    });
    for (const t of REQUEST_FRAMES) on(t, (f) => this.request(link, f));
    on("reload.request", (f) => this.hooks.reload?.(this, f.auto));
    on("feed", (f) => this.hooks.feed?.(this, f));
    on("design.live", (f) => this.hooks.designLive?.(this, f));
    on("wk", (f) => this.hooks.worker?.(this, f));
    on("wk.watch", (f) => this.hooks.worker?.(this, f));
    on("wk.unwatch", (f) => this.hooks.worker?.(this, f));
    on("run", (f) => this.runEvent(link, f));
    on("tool.backResult", (f) => {
      const b = this.backs.get(f.id);
      if (!b) return;
      this.backs.delete(f.id);
      if (f.ok) b.resolve(f.result);
      else b.reject(new Error(f.error.message));
    });
    on("exit", (f) => {
      if (f.cause === "reload") this.reloadingNow = true;
      else this.ended = true;
      this.hooks.exit?.(this, f.cause);
      // Heard: nothing more goes to it (a pane's send is refused back, clientMessage), and the
      // process, which waits for this close, sees every frame sent before it.
      link.close();
    });
    void link.closed.then((end) => {
      if (this.link !== link) return; // repointed since
      this.flushAck(link);
      this.linkDropped();
      this.hooks.linkEnd?.(this, end);
    });
    this.pushLinkLive();
    this.pushEditsAsked();
  }

  /** What the chat asks of the server: a server-hosted tool call, its abort, an ask. */
  private request(link: Link, f: RequestFrame): void {
    if (f.t === "tool.call") void this.runTool(f);
    else if (f.t === "tool.abort") this.running.get(f.effectId)?.abort();
    else answerAsk(link, this.path, f);
  }

  private failPending(): void {
    for (const p of this.pending.values()) p.reject(noAnswer(UNREACHABLE));
    this.pending.clear();
    for (const b of this.backs.values()) b.reject(noAnswer(UNREACHABLE));
    this.backs.clear();
    this.relinked?.reject(noAnswer(UNREACHABLE));
    this.relinked = null;
  }

  /** The link dropped while the handle lives on (it may be linked again): a keyed send or a turn's
      end waits to be sent once more; every other command in flight fails, its outcome unknown. */
  private linkDropped(): void {
    for (const [id, p] of this.pending) {
      if (p.resend || this.resendable(p.call)) {
        p.resend = true;
        continue;
      }
      this.pending.delete(id);
      p.reject(noAnswer(UNREACHABLE));
    }
    for (const b of this.backs.values()) b.reject(noAnswer(UNREACHABLE));
    this.backs.clear();
    // Those kept for a resend fail too unless the link is back in time.
    if ([...this.pending.values()].some((p) => p.resend)) void this.waitRelink().catch(() => this.failPending());
    // So do the panes' sends the chat hasn't answered: back to their composers. A handle that ended takes no relink.
    if (this.ended) this.handBackOwed();
    else if (this.owed.size) this.awaitRelinkForOwed();
  }

  // ---- panes' sends the chat hasn't answered (OwedSend) --------------------------------------------------

  private owe(sendId: string, paneId: string, frame: FrameOf<"client.msg">, written: boolean): void {
    this.owed.delete(sendId);
    this.owed.set(sendId, { paneId, frame, written });
    // A chat that never answers must not grow this: the oldest is handed back (refuseOwed), never let go in silence.
    if (this.owed.size > OWED_SENDS_MAX) {
      const [oldest, o] = this.owed.entries().next().value!;
      this.owed.delete(oldest);
      this.refuseOwed(o);
    }
  }

  /** A chat's frame to pane `paneId`: the send it answers is no longer owed. */
  private heardAnswer(paneId: string, json: string): void {
    const a = answerOf(json);
    if (!a) return;
    if ("id" in a) this.owed.delete(a.id);
    else for (const [id, o] of this.owed) if (o.paneId === paneId) this.owed.delete(id);
  }

  /** The link is down with sends owed: each comes back unless it is linked again in time. */
  private awaitRelinkForOwed(): void {
    const wait = this.waitRelink();
    if (this.owedWait === wait) return; // already waited on for owed sends: its outcome covers these too
    this.owedWait = wait;
    wait.catch(() => this.handBackOwed());
  }
  /** The relink wait the owed sends hang on (a command's own wait may have started it). */
  private owedWait: Promise<void> | null = null;

  /** After a relink to the same process: each owed send goes to the chat again, oldest first. */
  private sendOwed(): void {
    for (const [id, o] of this.owed) {
      if (!this.clients.has(o.paneId)) {
        this.owed.delete(id);
        continue;
      }
      if (!this.link.send(o.frame)) {
        if (this.link.isOpen) {
          // It can't be written at all (never the case for a frame written once): back to its pane now.
          this.owed.delete(id);
          this.refuseOwed(o);
        }
        // The link dropped again: linkDropped waits once more.
        return;
      }
      o.written = true;
    }
  }

  /** No relink in time, a process replaced, or the handle ended: each owed send comes back to its pane. */
  private handBackOwed(): void {
    const owed = [...this.owed.values()];
    this.owed.clear();
    for (const o of owed) this.refuseOwed(o);
  }

  /** One owed send back to its pane: a written one says it may have arrived, an unwritten one that it wasn't sent. A pane no longer attached (it went while
      the link was down) gets it as the chat's saved draft, as a pane that left gets a refusal (server/ws.ts). */
  private refuseOwed(o: OwedSend): void {
    const msg = o.frame.msg;
    const refusal = o.written ? maybeSentRefusal(msg) : unreachedRefusal(msg);
    if (!refusal) return;
    const client = this.clients.get(o.paneId);
    if (client) return client.send(refusal);
    putBackDraftOf(this.path, msg);
  }

  /** A command safe to send again: a keyed send (answered with its first receipt), a turn's end, or an
      open cut off by the process exiting for a reload (the replacement answers it, never "unreachable"). */
  private resendable(call: ChatCall): boolean {
    if (call.method === "turnEnd") return true;
    if (call.method === "reacquire" && this.reloadingNow) return true;
    return call.method === "send" && !!(call.args as { key?: string }).key;
  }

  /** Resolves when the link is back (repoint), or rejects after RELINK_WAIT_MS or when the handle ends. */
  private waitRelink(): Promise<void> {
    if (!this.relinked) {
      let resolve!: () => void;
      let reject!: (e: unknown) => void;
      const promise = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)));
      const timer = setTimeout(() => {
        if (this.relinked?.promise === promise) this.relinked = null;
        reject(noAnswer(UNREACHABLE));
      }, relinkWait.ms);
      timer.unref?.();
      void promise.then(
        () => clearTimeout(timer),
        () => clearTimeout(timer),
      );
      this.relinked = { promise, resolve, reject };
    }
    return this.relinked.promise;
  }

  // ---- run events (a special loadout's, §app.chat-processes/special-kinds) -----------------------------

  /** A run event: its kind hears it once, in arrival order; acknowledged in batches. */
  private runEvent(link: Link, f: FrameOf<"run">): void {
    if (f.n <= this.runN) return this.scheduleAck(link);
    this.runN = f.n;
    const kind = this.mirror.special;
    try {
      if (kind) specialHostOf(kind)?.runEvent?.(this.path, f.event, f.n);
    } catch (err) {
      console.error("[chat] run event listener failed", err);
    }
    // A fact (a run's start or end, the person's message, a card click) is acknowledged at once, so a
    // restart can catch few of them unacknowledged; ticks are acknowledged in batches.
    if (FACTS.has(f.event.type)) this.flushAck(link);
    else this.scheduleAck(link);
  }
  private scheduleAck(link: Link): void {
    if (this.ackTimer) return;
    this.ackTimer = setTimeout(() => this.flushAck(link), RUN_ACK_MS);
    this.ackTimer.unref?.();
  }
  private flushAck(link: Link): void {
    if (this.ackTimer) clearTimeout(this.ackTimer);
    this.ackTimer = null;
    if (this.runN > 0 && link.isOpen) link.send({ t: "run.ack", n: this.runN });
  }

  private replied(reply: ChatReply): void {
    const p = this.pending.get(reply.id);
    if (!p) return;
    this.pending.delete(reply.id);
    if (reply.ok) p.resolve(reply.result);
    else p.reject("refusal" in reply ? errorOfRefusal(reply.refusal) : new Error(reply.error.message));
  }

  async call<M extends ChatMethod>(method: M, args: ChatMethods[M]["args"]): Promise<ChatMethods[M]["result"]> {
    // A message or a worker's start: a retired folder comes back first (§chat.worktrees/retirement).
    if (STARTS_WORK.has(method) && this.hooks.needsBeforeMessage?.(this)) {
      const gate = this.gateOnce();
      this.messageGate = gate;
      const refused = await gate;
      if (refused) throw refused;
    }
    // A chat whose link is down while its handle lives (reconnecting, a reload's swap) is waited for.
    if (!this.link.isOpen && !this.ended) await this.waitRelink();
    // A handle that ended (the process died, exited or was let go) takes no command: the next open starts afresh.
    if (!this.link.isOpen || this.ended) throw noAnswer(UNREACHABLE);
    const call: ChatCall<M> = { id: `${this.epoch}:${++this.calls}`, epoch: this.epoch, chatId: this.chatId, method, args };
    return new Promise((resolve, reject) => {
      this.pending.set(call.id, { call: call as ChatCall, resend: false, resolve: resolve as (v: unknown) => void, reject });
      if (!this.link.send({ t: "call", call: call as ChatCall })) {
        this.pending.delete(call.id);
        reject(noAnswer(UNREACHABLE));
      }
    });
  }

  // ---- browser frames -------------------------------------------------------------------------------

  attach(client: ChatClient): void {
    const clientId = randomUUID();
    this.clients.set(clientId, client);
    this.ids.set(client, clientId);
    // With the link down this sends nothing: the pane is attached when the chat is linked again
    // (repoint), or told it stopped (endPanes).
    this.sendAttach(clientId, client, true);
  }
  /** `first`: the pane's own attach, the only one that says which rows it holds (a relink's hello
      is the usual one). */
  private sendAttach(clientId: string, client: ChatClient, first = false): void {
    this.link.send({
      t: "client.attach",
      clientId,
      client: {
        clientId,
        ...(client.notUser ? { notUser: true as const } : {}),
        ...(client.wire ? { wire: client.wire } : {}),
        ...(client.tail ? { tail: true } : {}),
        ...(client.pull ? { pull: client.pull } : {}),
        ...(first && client.pull && client.have ? { have: client.have } : {}),
      },
    });
  }
  /** The chat's last `profile` frame, as its process sent it (before the server's note). */
  private lastProfile: string | null = null;
  override resendProfile(): void {
    if (!this.lastProfile) return;
    const json = withDefaultNote(this.path, this.lastProfile);
    for (const c of this.clients.values()) {
      if (c.sendRaw) c.sendRaw(json);
      else c.send(JSON.parse(json));
    }
  }
  clientMessage(client: ChatClient, msg: ChatClientMessage): void {
    if ((msg.type === "prompt" || msg.type === "steer") && (this.gating > 0 || this.hooks.needsBeforeMessage?.(this))) {
      // In order, each after the folder is back and a first message's re-check; a chat whose folder is there costs one stat.
      this.gating++;
      this.messageGate = this.gateOnce().then((refused) => {
        this.gating--;
        // Refused before it reached the chat (a first message whose rebuild failed): the pane gets its draft back.
        if (refused) {
          const clientId = (msg as { clientId?: unknown }).clientId;
          client.send({ type: "error", code: "refused", message: refused.message, ...(typeof clientId === "string" ? { clientId } : {}) });
          return;
        }
        this.deliverAfterGate(client, msg);
      });
      return;
    }
    // A Stop while the link is down and messages wait on the gate goes behind them, so it hands them back too
    // (deliverClientMessage); with the link down it would reach no chat sooner anyway.
    if (msg.type === "abort" && this.gating > 0 && !this.link.isOpen) {
      this.messageGate = this.messageGate.catch(() => undefined).then(() => this.deliverClientMessage(client, msg));
      return;
    }
    this.deliverClientMessage(client, msg);
  }
  /** The folder's return and a first message's check, once however many messages wait on them: the error that refuses
      this message, or null when it may go. Never rejects, so one refusal never stops the messages behind it. */
  private gateOnce(): Promise<Error | null> {
    return this.messageGate
      .catch(() => undefined) // whatever happened to the message ahead is that message's
      .then(() => (this.hooks.needsBeforeMessage?.(this) ? this.hooks.beforeMessage?.(this) : undefined))
      .then(
        () => null,
        (err: unknown) => (err instanceof Error ? err : new Error(String(err))),
      );
  }
  /** After a reopen the pane's socket is on its way to reconnecting: a prompt it sent goes in as a send, not through a client the chat no longer knows. */
  private deliverAfterGate(client: ChatClient, msg: ChatClientMessage): void {
    const clientId = this.ids.get(client);
    if (clientId && this.reopened.has(clientId) && msg.type === "prompt") {
      const m = msg as Extract<ChatClientMessage, { type: "prompt" }>;
      void this.call("send", { text: String(m.text ?? ""), ...(m.images ? { images: m.images } : {}), origin: "client", ...(m.clientId ? { clientId: m.clientId } : {}), byPerson: true, report: true } as ChatMethods["send"]["args"]).catch((err: Error) => {
        const refusal = unsentRefusal(msg);
        if (refusal) client.send(refusal);
        console.warn(`[retire] a message after a reopen: ${err.message}`);
      });
      return;
    }
    this.deliverClientMessage(client, msg);
  }
  /** Reopen the chat in this same process (its folder back, or its folder's decisions changed before its first
      message: `folderRule`): every pane reconnects. */
  async reopenHere(args: ChatMethods["reopenHere"]["args"] = {}): Promise<void> {
    for (const id of this.clients.keys()) this.reopened.add(id);
    await this.call("reopenHere", args);
  }
  private deliverClientMessage(client: ChatClient, msg: ChatClientMessage): void {
    const clientId = this.ids.get(client);
    const member = frameMember(msg);
    const sendId = owedIdOf(msg);
    if (clientId && !this.ended) {
      const frame: FrameOf<"client.msg"> = { t: "client.msg", clientId, msg, ...(member ? { member } : {}) };
      const open = this.link.isOpen;
      if (this.link.send(frame)) {
        if (sendId) this.owe(sendId, clientId, frame, true);
        return;
      }
      // The link is down (or dropped as it was written) while the handle lives, not for a reload's swap: the message
      // waits for the relink, and comes back if it isn't in time.
      if (sendId && !this.link.isOpen && !this.reloadingNow) {
        this.owe(sendId, clientId, frame, open);
        this.awaitRelinkForOwed();
        return;
      }
      // A Stop that can't reach the chat: nothing this pane sent goes again after the relink, so nothing it stopped
      // starts later; each comes back to it now (written: it may have arrived).
      if (msg.type === "abort" && !this.link.isOpen) {
        for (const [id, o] of this.owed) {
          if (o.paneId !== clientId) continue;
          this.owed.delete(id);
          this.refuseOwed(o);
        }
        return;
      }
    }
    // No process to take it (exited, stopping, or its link down): a prompt goes back to the pane.
    const refusal = unsentRefusal(msg);
    if (refusal) client.send(refusal);
  }
  detach(client: ChatClient): void {
    const clientId = this.ids.get(client);
    if (!clientId) return;
    this.ids.delete(client);
    this.clients.delete(clientId);
    // Its sends the chat never answered: with the link up the chat has them (its answer has no pane to reach); with
    // the link down none can go again, so each comes back as the chat's saved draft.
    for (const [id, o] of this.owed) {
      if (o.paneId !== clientId) continue;
      this.owed.delete(id);
      if (!this.link.isOpen) this.refuseOwed(o);
    }
    this.link.send({ t: "client.detach", clientId });
  }

  /** Every pane is told `message` and its socket closed, so it reconnects (a death, or a chat this
      server can no longer talk to). The handle is done. */
  endPanes(message: string, code: "internal" | "reloaded" = "internal"): void {
    this.closePanes({ type: "error", code, message }, code === "internal" ? "chat process stopped" : "chat closed");
  }
  /** An archive is about to drain the chat: from here its goodbye ("reconnect") is kept from the
      panes, which are told `closed` once the drain returned (closePanesQuietly). */
  beginQuietClose(): void {
    this.quietClose = true;
  }
  /** An archive's drain is under way (beginQuietClose). */
  get closingQuietly(): boolean {
    return this.quietClose;
  }
  private quietClose = false;
  /** The chat closed for being quiet (§app.chat-processes/idle-stop) or was archived: each pane is
      told so, then its socket closes with a code no tab retries (CHAT_CLOSED_CLOSE_CODE), so a tab on
      an older bundle stays down too. Only the panes: the handle's calls are its owner's to end, after
      the chat's drain (endPanes), so a call the chat took is never failed before it answers. */
  closePanesQuietly(reason: "idle" | "archived"): void {
    // Each pane hands back every send it never had acknowledged when it hears `closed` (its socket's too, server/ws.ts).
    this.owed.clear();
    for (const c of this.clients.values()) {
      c.send({ type: "closed", reason });
      c.close?.(CHAT_CLOSED_CLOSE_CODE, "chat closed");
    }
    this.clients.clear();
    this.ids.clear();
  }
  private closePanes(last: ChatServerMessage, reason: string): void {
    this.ended = true;
    this.reloadingNow = false;
    // What the chat never answered comes back first, while its pane still listens.
    this.handBackOwed();
    this.failPending();
    for (const c of this.clients.values()) {
      c.send(last);
      c.close?.(4500, reason);
    }
    this.clients.clear();
    this.ids.clear();
  }

  // ---- kernel and pushes ------------------------------------------------------------------------------

  /** Ask the chat to close (idle, reload, archive, operator): refused unless quiet, or `force`. */
  async drain(reason: FrameOf<"drain">["reason"], opts: { force?: boolean; message?: string; withinMs?: number } = {}): Promise<{ ok: true } | { ok: false; why: string }> {
    const id = randomUUID();
    const answer = awaitFrame(this.link, "drained", opts.withinMs ?? 30_000, (f) => f.id === id);
    if (!this.link.send({ t: "drain", id, reason, force: opts.force ?? false, ...(opts.message ? { message: opts.message } : {}) })) return { ok: false, why: UNREACHABLE };
    try {
      const f = await answer;
      return f.ok ? { ok: true } : { ok: false, why: f.why };
    } catch (err) {
      return { ok: false, why: err instanceof Error ? err.message : String(err) };
    }
  }

  /** The server is stopping: say so and let go. The chat runs on. */
  bye(): void {
    this.flushAck(this.link);
    this.link.send({ t: "bye", reason: "server-stopping" });
    this.link.close();
  }

  pushLinkLive(): void {
    const id = this.mirror.sessionId;
    this.link.send({ t: "push", kind: "link-live", ids: id && this.hooks.linkLive?.(id) ? [id] : [] });
  }
  /** Whether this chat asks here before an edit (§app.extensions/edit-ask). */
  pushEditsAsked(): void {
    this.link.send({ t: "push", kind: "edits-asked", on: editsAsked() });
  }
  /** A mode an extension brings was approved in some chat: this one's pages hear what it has on now. */
  pushExtensionModes(): void {
    this.link.send({ t: "push", kind: "extension-modes" });
  }
  pushLinksChanged(sessionIds: readonly string[]): void {
    this.link.send({ t: "push", kind: "links-changed", sessionIds: [...sessionIds] });
    this.pushLinkLive();
  }
  /** Every pane of this chat re-reads its setup (§chat.context-approval/live): its folder's list changed. */
  pushSetupChanged(): void {
    for (const c of this.clients.values()) c.send({ type: "setup_changed" });
  }
  /** A special chat's composer, as its kind says it is now (closed: why; open: null). */
  pushComposerClosed(text: string | null): void {
    this.link.send({ t: "push", kind: "special", composerClosed: text });
  }
  pushCode(state: FrameOf<"push"> extends infer P ? (P extends { kind: "code"; state: infer S } ? S : never) : never, detail?: string): void {
    this.link.send({ t: "push", kind: "code", state, ...(detail ? { detail } : {}) });
  }

  /** A worker host's answer or feed frame to this parent chat (proto 3); dropped while the link is down
      (the chat asks again at its next control). */
  sendWorker(f: FrameOf<"wk.result"> | FrameOf<"wk.feed">): void {
    if (this.link.isOpen) this.link.send(f);
  }

  releaseIdleModelChild() {
    return this.call("releaseIdleModelChild", {});
  }

  // ---- server-hosted tools ------------------------------------------------------------------------------

  private async runTool(f: FrameOf<"tool.call">): Promise<void> {
    const link = this.link;
    const call: ServerToolCall = f.call;
    const abort = new AbortController();
    this.running.set(call.effectId, abort);
    try {
      // Who calls is the link's chat, by this server's own record of it: the frame is the process's word, and never decides it.
      if (call.chatId !== this.path) throw new Error(NOT_THIS_CHAT);
      const snap = await fileSnapshot(this.path, f.ctx);
      if (snap.id !== null && f.ctx.sessionId !== snap.id) throw new Error(NOT_THIS_CHAT);
      const ctx = snap.ctx;
      // What the call reads of the chat is its file as it stood, plus what it wrote since; its writes
      // and nested tools are calls back to the chat, within this call (§app.harness/session-special).
      const back = (frame: { op: "append"; kind: string; data: unknown; announce: boolean } | { op: "tool"; name: string; toolCallId: string; params: unknown }): Promise<unknown> =>
        new Promise((resolve, reject) => {
          const id = `b${++this.backN}`;
          this.backs.set(id, { resolve, reject });
          if (!link.send({ t: "tool.back", id, effectId: call.effectId, ...frame } as FrameOf<"tool.back">)) {
            this.backs.delete(id);
            reject(noAnswer(UNREACHABLE));
          }
        });
      const outcome = await deliverServerToolCall(call, {
        signal: abort.signal,
        onUpdate: (update: ToolResult) => link.send({ t: "tool.update", effectId: call.effectId, update }),
        ctx,
        chat: {
          branch: () => ctx.branch(),
          entries: () => snap.entries(),
          append: async (kind, data, o): Promise<EntryId> => {
            const r = (await back({ op: "append", kind: kind.type, data, announce: !!o?.announce })) as { entryId: string; entry: HEntry };
            snap.add(r.entry);
            return r.entryId;
          },
          tool: (name) => ({
            execute: async (toolCallId: string, params: unknown) => (await back({ op: "tool", name, toolCallId, params })) as ToolResult,
          }),
        },
      });
      // A server-hosted tool ran in this process and may have written any store a row reads (the Overseer's tools do):
      // no row is kept past it, as no row is past a tool's end in the chat's own process.
      sessionsChanged();
      // A server action (a reserved @name) answers with its own result, as the loopback does (actionOutcome).
      const answer = call.name.startsWith("@") && outcome.ok ? ({ ok: true, result: outcome.result.details } as typeof outcome) : outcome;
      link.send({ t: "tool.result", effectId: call.effectId, outcome: answer });
    } catch (err) {
      link.send({ t: "tool.result", effectId: call.effectId, outcome: { ok: false, error: { message: err instanceof Error ? err.message : String(err) } } });
    } finally {
      this.running.delete(call.effectId);
    }
  }
}

/** The client id of a prompt or steer the handle keeps until the chat answers it (OwedSend); null for anything else
    (a command from shell mode is never sent twice, §chat.shell-mode/who). */
function owedIdOf(msg: ChatClientMessage): string | null {
  if (msg.type !== "prompt" && msg.type !== "steer") return null;
  return typeof msg.clientId === "string" && msg.clientId ? msg.clientId : null;
}

/** A pane's send that comes back with no pane to hear it: the chat's saved draft (a card's click never is, as
    shared/held-sends draftTexts). */
function putBackDraftOf(path: string, msg: ChatClientMessage): void {
  if (msg.type !== "prompt" && msg.type !== "steer") return;
  if (msg.type === "prompt" && typeof msg.confirm === "string" && msg.confirm) return;
  putBackDraft(idOf(path), [String(msg.text ?? "")]);
}

/** The chat's "this chat is going, reconnect" to a pane (its dispose's broadcast, or a message refused
    after it): `{type:"error", code:"reloaded"}`. */
function isReconnectGoodbye(json: string): boolean {
  if (!json.includes('"reloaded"')) return false;
  try {
    const m = JSON.parse(json) as { type?: unknown; code?: unknown };
    return m.type === "error" && m.code === "reloaded";
  } catch {
    return false;
  }
}
