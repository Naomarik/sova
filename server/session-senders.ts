// Who started a chat and who typed each message (§app.extensions/senders), recorded only while an active
// extension's offers name `senders` (shared/extension-offers.ts RECORD_KINDS), asked of the cached active list
// (server/extensions.ts recordsAsked), never of a file on the hot path. Who typed each message is the
// `sova-member-sent` marker in the chat's own file (server/harness/state-kinds.ts MEMBER_SENT, written by the chat:
// server/chat-manager.ts). Who started it is a sidecar, `<state root>/session-started-by.jsonl`, a line per chat:
// never a byte into a JSONL, and never created while nothing asks for it (an extension asking for senders, or login
// reservations set up here, on or off: server/login-reservations.ts reads it for the logins a chat runs on). Neither is ever the model's to read.
import { appendFileSync, closeSync, mkdirSync, openSync, readSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Context } from "hono";
import { MEMBER_SENT } from "./harness/state-kinds";
import { stateView } from "./harness/state-view";
import { readBranch } from "./harness/pi/reader";
import { agentRoot, stateRoot } from "./state-root";
import { readReservations } from "../pi-config/extensions/claude-code/login-reservations.ts";
import { listenerPeer, requestExtension } from "./auth";
import { CALLER_HEADER, callerKeys } from "./caller-keys";
import { recordsAsked } from "./extensions";
import type { MemberCaller } from "./member-frame";
import { EXTENSION_SENDER_PREFIX, OPERATOR_CALLER, peerCaller } from "../shared/senders";

/** GET /api/sessions/senders's answer (§app.extensions/senders). */
export interface SessionSenders {
  /** Who started it, when that was recorded; null: started while nothing asked, or neither by POST /api/sessions nor a fork of it. */
  startedBy: (MemberCaller & { at: number }) | null;
  /** Each user message's caller, oldest first, on the chat's current branch. */
  messages: Array<MemberCaller & { entryId: string }>;
}

/** Whether Sova records senders now: an active extension asks (the cached list, no file read). */
export const sendersAsked = (): boolean => recordsAsked("senders");

/**
 * Who this request is, as a caller string: a linked computer by its mesh node identity, an extension by its key,
 * else this machine's operator (its page, its token, a chat or the Overseer on it).
 */
export function callerOf(c: Context): MemberCaller {
  const peer = listenerPeer(c);
  if (peer) return { by: peerCaller(peer.nodeId), ...(peer.label ? { label: peer.label } : {}) };
  const ext = requestExtension(c);
  if (ext) return { by: `${EXTENSION_SENDER_PREFIX}${ext}` };
  return { by: OPERATOR_CALLER };
}

/** Who typed a chat socket's prompt or steer (server/ws.ts), while senders are asked: this machine's page
    (`who` null), or a linked computer's socket (`local`, with the peer the listener named). A program's socket
    (a script, a chat, a key, the Overseer) names no one. Nothing asked: undefined, at the cost of one set lookup. */
export function memberOfSocket(who: string | null, peer: { nodeId: string; label: string } | undefined): MemberCaller | undefined {
  if (!sendersAsked()) return undefined;
  if (who === null) return { by: OPERATOR_CALLER };
  if (who === "local" && peer) return { by: peerCaller(peer.nodeId), ...(peer.label ? { label: peer.label } : {}) };
  return undefined;
}

/** The caller beside a REST send, while senders are asked: a linked computer's, or the operator's own page or token. */
export function memberOfSend(c: Context): MemberCaller | undefined {
  if (!sendersAsked()) return undefined;
  const caller = callerOf(c);
  return caller.by.startsWith(EXTENSION_SENDER_PREFIX) ? undefined : caller;
}

// ---- who started it ----------------------------------------------------------------------------

/** One line per chat started while senders were asked or login reservations were set up, appended (a create costs one
    short write whatever the file holds; several servers on one root append side by side), mode 0600. Read by the
    extensions' read and by a chat's login context (server/login-reservations.ts), newest line wins. */
export const startedByFile = (): string => join(stateRoot(), "session-started-by.jsonl");

type StartedBy = MemberCaller & { at: number };

/** Login reservations were set up here, switched on or off (or unreadable): one stat of their record. */
export const reservationsSetUp = (): boolean => readReservations(agentRoot()).kind !== "absent";

/** How far a worker's chain is followed up to the chat that started it. */
const PARENT_HOPS_MAX = 8;
/** A worker chat's parent chat (the chat router's records); undefined for a chat nobody's worker. */
let parentChatOf: (chatId: string) => string | undefined = () => undefined;
export const setParentChats = (fn: (chatId: string) => string | undefined): void => {
  parentChatOf = fn;
};

/** Whether a chat is another chat's helper or team member. */
export const isHelperChat = (chatId: string): boolean => parentChatOf(chatId) !== undefined;

/** Who started the chat at the top of `chatId`'s worker chain, if recorded; throws as startedByOf does. */
export function topStarterOf(chatId: string, parentOf: (id: string) => string | undefined = parentChatOf): StartedBy | null {
  let root = chatId;
  for (let i = 0; i < PARENT_HOPS_MAX; i++) {
    const up = parentOf(root);
    if (!up || up === root) break;
    root = up;
  }
  return startedByOf(root);
}

/** Who a session about to be made belongs to (starterFor), for noteStartedBy. */
export interface Starter {
  /** Null: nobody recorded, so nothing is. */
  caller: MemberCaller | null;
  /** Login reservations are set up: it must be recorded, or no session is made. */
  must: boolean;
}

/** Where a request Sova makes to itself for someone keeps theirs (asked-by.ts): in its environment, which no client sets. */
export const ASKER = Symbol("sova-asker");

/**
 * Who a session or copy made by this request belongs to: its caller, or, once login reservations are set up and a chat
 * running here makes it (its own key, good only while its process runs), whoever started that chat. `caller` null when
 * that isn't recorded, or when the key names no running chat (its process ended or was reloaded, or the key isn't ours):
 * the new one then has no starter either, rather than this Sova's page for one, whose logins it could gain. Only a
 * request with no key is the page's. Never in `callerOf`: what else a chat does stays its own.
 *
 * Null: not known, so no session is made. After a restart a chat that ran on has a key this server can't place until it
 * has found the chats again (`chatsKnown`, chat-handle.ts; its workers' parents are read before that): waited for, and
 * never taken for the page meanwhile. Nothing is read or waited for with no reservations record, or no key.
 */
export async function starterFor(c: Context, chatsKnown: () => Promise<boolean>): Promise<Starter | null> {
  if (!reservationsSetUp()) return { caller: sendersAsked() ? callerOf(c) : null, must: false };
  const asker = (c.env as { [ASKER]?: Context } | undefined)?.[ASKER];
  if (asker) return starterFor(asker, chatsKnown);
  const caller = callerOf(c);
  const key = c.req.header(CALLER_HEADER);
  if (caller.by !== OPERATOR_CALLER || key === undefined) return { caller, must: true };
  let from = callerKeys.callerOf(key);
  if (!from.startsWith("chat:")) {
    if (!(await chatsKnown())) {
      console.warn("[senders] a session was not made: the chats that ran on through the restart aren't back yet, and one of them asked for it");
      return null;
    }
    from = callerKeys.callerOf(key);
    if (!from.startsWith("chat:")) return { caller: null, must: true };
  }
  let top: StartedBy | null;
  try {
    top = topStarterOf(from.slice("chat:".length));
  } catch (err) {
    console.warn(`[senders] a session was not made: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
  return { caller: top && { by: top.by, ...(top.label ? { label: top.label } : {}) }, must: true };
}

/**
 * Record who started `sessionId`. False when it must be and couldn't: the caller makes no session, since one with no
 * starter would never be held to the login reservations.
 */
export function noteStartedBy(sessionId: string, { caller, must }: Starter): boolean {
  if (!caller) return true;
  try {
    const file = startedByFile();
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify({ id: sessionId, ...caller, at: Date.now() })}\n`, { mode: 0o600 });
    // Read back: a line an earlier write left unfinished (a full disk) swallows this one.
    if (must && startedByOf(sessionId)?.by !== caller.by) throw new Error("it doesn't read back");
    return true;
  } catch (err) {
    console.warn(`[senders] could not record who started ${sessionId}: ${err instanceof Error ? err.message : String(err)}`);
    return !must;
  }
}

/**
 * The who-started record, indexed: id → its newest good line, read once and then only the bytes appended since (by
 * this server or another on the same state root), so a lookup costs one stat however many chats were started before.
 * A file replaced (another inode) or cut shorter is read again from its start; a restart reads it once. A line not
 * yet ended by its newline waits for it; one cut short by a crash costs only itself. Entries are never pruned: an
 * archived chat can come back, and each entry is one short line. No file: nobody recorded. One that can't be read now
 * leaves the copy as it is, and the next lookup tries again.
 */
interface StartedByIndex {
  file: string;
  ino: number;
  /** Bytes of the file read so far. */
  size: number;
  /** The bytes after the last newline read: a line still being written. */
  tail: string;
  byId: Map<string, StartedBy>;
}
let index: StartedByIndex | null = null;
let bytesRead = 0;

/** The index brought up to date, or why it couldn't be (`index` is then the copy from before, if any). */
function refreshStartedBy(): unknown {
  const file = startedByFile();
  if (index && index.file !== file) index = null;
  let fd: number | undefined;
  try {
    const st = statSync(file);
    if (!st.isFile()) throw new Error("it isn't a file");
    const at: StartedByIndex = !index || index.ino !== st.ino || st.size < index.size ? { file, ino: st.ino, size: 0, tail: "", byId: new Map() } : index;
    if (st.size > at.size) {
      const buf = Buffer.alloc(st.size - at.size);
      fd = openSync(file, "r");
      const n = readSync(fd, buf, 0, buf.length, at.size);
      bytesRead += n;
      const lines = (at.tail + buf.subarray(0, n).toString("utf8")).split("\n");
      at.tail = lines.pop() ?? "";
      at.size += n;
      for (const line of lines) {
        let r: { id?: unknown; by?: unknown; label?: unknown; at?: unknown } | null;
        try {
          r = JSON.parse(line);
        } catch {
          continue; // a line cut short by a crash costs only itself
        }
        if (!r || typeof r.id !== "string" || typeof r.by !== "string" || !r.by || typeof r.at !== "number") continue;
        at.byId.set(r.id, { by: r.by, ...(typeof r.label === "string" && r.label ? { label: r.label } : {}), at: r.at });
      }
    }
    index = at;
    return at.size < st.size ? new Error("it was read only in part") : null;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") return err;
    index = null;
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Who started `sessionId`, if recorded: its newest good line. Throws when that can't be told: the record can't be read
    now and the copy of it doesn't name this session. */
export function startedByOf(sessionId: string): StartedBy | null {
  const failed = refreshStartedBy();
  const who = index?.byId.get(sessionId) ?? null;
  if (!who && failed) throw new Error(`who started ${sessionId} can't be read: ${failed instanceof Error ? failed.message : String(failed)}`);
  return who;
}

/** Tests: the bytes the index has read, and a restart (the index forgotten). */
export const startedByBytesReadForTest = (): number => bytesRead;
export const forgetStartedByIndexForTest = (): void => {
  index = null;
};

/** Both, for the session file at `path` with id `sessionId`: the read extensions use. */
export async function sessionSenders(path: string, sessionId: string): Promise<SessionSenders> {
  const branch = await readBranch(path);
  const messages = stateView(branch)
    .list(MEMBER_SENT)
    .map((r) => ({ entryId: r.data.targetId, by: r.data.by, ...(r.data.label ? { label: r.data.label } : {}) }));
  let startedBy: StartedBy | null = null;
  try {
    startedBy = startedByOf(sessionId);
  } catch {
    // can't be read now: not said
  }
  return { startedBy, messages };
}
