import { CREATE_NOT_SENT, createNotNamed } from "../shared/profiles";
import { typedMajorMode } from "./mode-state";
import { statSync } from "node:fs";
import { acquireChatHandle, chatStartRefusal } from "./chat-handle";
import { readOverseerState } from "./overseer-store";
import { projectOverseerOfPath } from "./project-overseer-store";
import { getSessionSummary, idOf, indexedSessionPaths, listSessionFiles } from "./sessions-index";
import { ARCHIVED_REFUSAL } from "./archived-sessions";
import { EXTENSION_CARD_DOORS } from "./extension-doors";
import type { ExtensionSender } from "./extension-sender";
import { queueChatRole } from "../shared/merge-queue";
import { CHECK_CHAT_REFUSAL } from "../shared/quiet-chats";
import { outsideSentHeader } from "../shared/profiles";
import { viewConversation } from "./archive-compress/view";
import { compressedAt } from "./archive-compress/store";

/**
 * Prompting one session and finding sessions by id, as every caller does it (the Overseer, a project
 * overseer, a build's effects, the routes): no caller's own state lives here.
 */

export type PromptDelivery = "followUp" | "steer";
/** `kind`: "prompt" = it started a turn now; otherwise it was queued behind the running turn (or a
    compaction) as that kind. */
export type PromptResult =
  | { ok: true; queued: boolean; kind: "prompt" | PromptDelivery; compacting?: true }
  | { ok: false; status: 400 | 404 | 409; error: string };

const promptedHooks: (() => void)[] = [];
/** After a prompt went into a session (the Overseer's digest is read again). */
export function onSessionPrompted(fn: () => void): void {
  promptedHooks.push(fn);
}

/** Session id → path: the listing cache first, else one walk of the sessions dir. */
export async function pathOfId(id: string): Promise<string | null> {
  // A compressed chat read through its copy, inside the read that reads it (server/archive-compress/view.ts).
  const viewed = viewConversation(id);
  if (viewed) return viewed;
  const known = indexedSessionPaths().get(id);
  if (known) return known;
  for (const p of await listSessionFiles()) if (idOf(p) === id) return p;
  return null;
}

/** When a session was last active (its file's mtime, as the session list says), by id, for the
    cards note's "may be stale" lines; paths come from the listing cache, so an id it doesn't hold
    reads as unknown. Shared with the project overseer. */
export function sessionActivity(): (sessionId: string) => string | undefined {
  const paths = indexedSessionPaths();
  return (id) => {
    const path = paths.get(id);
    if (!path) return undefined;
    try {
      return new Date(statSync(path).mtimeMs).toISOString();
    } catch {
      return undefined;
    }
  };
}

/** The tool catalogue for the prompt: one line per tool, from the same definitions the runtime registers. */
export function toolCatalogue(tools: { name: string; promptSnippet?: string; description: string }[]): string {
  return tools.map((t) => `- \`${t.name}\`: ${t.promptSnippet ?? t.description.split(". ")[0]}`).join("\n");
}

/** What promptSession may say about a send besides its text (each described on the function below). */
export interface PromptOptions {
  /** The current Overseer's id, vouched for by `overseerSender`. */
  sentBy?: string;
  /** How it joins a running turn's queue (default a follow-up). */
  delivery?: PromptDelivery;
  /** Present: a project overseer's sova_send; `id` names its conversation when known. */
  projectOverseer?: { id: string | undefined };
  /** The send's key (§app.chat-processes/server-messages): sent again, it is accepted once. */
  key?: string;
  /** The extension it is from (server/extension-sender.ts), never from a body: its header line and marker go on here (§app.extensions/name-badge). */
  fromExtension?: ExtensionSender | null;
  /** Who sent it (server/session-senders.ts memberOfSend), set only while an active extension asks for senders. */
  member?: { by: string; label?: string };
  /** A check chat's instructions, from its own start (server/check-chats.ts): the one message it takes. Never from a request. */
  checkStart?: true;
}

/**
 * POST /api/sessions/prompt: one message to one session, as its composer would send it. Idle (even
 * with subagents working) it starts a turn; mid-turn, or while a compaction runs, it joins the
 * session's queue as `delivery` (default a follow-up behind the turn; "steer" goes into the turn at
 * its next step), visible and removable there. With `sentBy` (the current Overseer's id, vouched
 * for by `overseerSender`) the message is marked as the Overseer's in the target's file once it
 * enters the context. `projectOverseer`: a project overseer's sova_send (Sova's own statechart effect,
 * in-process, never a request), marked the same way, naming its conversation when known
 * (§app.overseer/sent-marker), so it never counts as the user's answer (§chat.alignment/session-mark).
 */
export async function promptSession(path: string, text: string, options: PromptOptions = {}): Promise<PromptResult> {
  const { sentBy, delivery = "followUp", projectOverseer, key, fromExtension, member } = options;
  if (!text.trim()) return { ok: false, status: 400, error: "text must not be blank" };
  // Only a chat's own composer or mode menu picks Create: refused here, or the extension's refusal reaches nobody and the
  // sender is told it went (§chat.create-mode/per-chat-only).
  if (typedMajorMode(text) === "create") return { ok: false, status: 409, error: sentBy ? createNotNamed("the Overseer") : projectOverseer ? createNotNamed("a project overseer") : CREATE_NOT_SENT };
  const s = await getSessionSummary(path);
  // A compressed chat is an archived one (Archive compresses it at once): refused as archived, never "not found".
  if (!s && compressedAt(path)) return { ok: false, status: 409, error: ARCHIVED_REFUSAL };
  if (!s) return { ok: false, status: 404, error: "Session file not found" };
  const overseerId = sentBy && sentBy === readOverseerState()?.current ? sentBy : undefined;
  if (s.overseer) return { ok: false, status: 409, error: "That is the Overseer's own conversation." };
  if (projectOverseerOfPath(path)) return { ok: false, status: 409, error: "That is a project overseer's own conversation." };
  // Only a baton session's participants write in it, each through their own channel (§app.baton/attribution).
  if (s.baton) return { ok: false, status: 409, error: "That is a baton session: only its participants write in it." };
  // One message, its extension's instructions, sent by the start alone (server/check-chats.ts).
  if (s.checkChat && !options.checkStart) return { ok: false, status: 409, error: CHECK_CHAT_REFUSAL };
  if (fromExtension && queueChatRole(s.profile)) return { ok: false, status: 409, error: EXTENSION_CARD_DOORS.sendToQueueChat };
  if (s.live) return { ok: false, status: 409, error: `It is open in a terminal (pid ${s.live.pid}), so this server must not write to it.` };
  // A chat that moved away (its Moved row is archived), or is in a Move's switch, says where (§app.transport/switch).
  const moving = chatStartRefusal(path);
  if (moving) return { ok: false, status: 409, error: moving };
  // An archived chat starts for no message (§chat.transcript/instant-open, "An archived chat").
  if (s.archived) return { ok: false, status: 409, error: ARCHIVED_REFUSAL };
  let chat;
  try {
    chat = await acquireChatHandle(path);
  } catch (err) {
    return { ok: false, status: 409, error: err instanceof Error ? err.message : String(err) };
  }
  // Queue or start is decided by the chat from its own state, in one step (its send).
  let queued: boolean;
  const compacting = !chat.mirror.running && chat.mirror.compacting;
  try {
    const stamped = fromExtension ? `${outsideSentHeader(fromExtension, fromExtension.hop)}\n${text}` : text;
    const r = await chat.send({ text: stamped, origin: "server", checkModel: true, delivery, ...(key ? { key } : {}), ...(fromExtension ? { sentBySession: fromExtension } : {}), ...(member ? { sentByMember: member } : {}), ...(overseerId ? { sentByOverseer: { overseerId } } : projectOverseer ? { sentByOverseer: projectOverseer.id ? { overseerId: projectOverseer.id } : {} } : {}) });
    queued = r.queued;
  } catch (err) {
    return { ok: false, status: 409, error: err instanceof Error ? err.message : String(err) };
  }
  for (const fn of promptedHooks) fn();
  return queued ? { ok: true, queued, kind: delivery, ...(compacting ? { compacting: true as const } : {}) } : { ok: true, queued, kind: "prompt" };
}
